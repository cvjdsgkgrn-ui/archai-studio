// 网络安全边界测试：内网/回环地址必须拦截。
import test from 'node:test';
import assert from 'node:assert/strict';

const { isBlockedIp, assertPublicUrl, safeFetch } = await import('../server/src/security/net.mjs');

test('识别内网与回环 IPv4', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1']) {
    assert.equal(isBlockedIp(ip), true, `${ip} 应被拦截`);
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '203.208.60.1', '114.114.114.114']) {
    assert.equal(isBlockedIp(ip), false, `${ip} 不应被拦截`);
  }
});

test('识别 IPv6 回环与链路本地', () => {
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('fe80::1'), true);
  assert.equal(isBlockedIp('fd00::1'), true);
  assert.equal(isBlockedIp('2001:4860:4860::8888'), false);
});

test('拒绝非 http(s) 协议与带账号密码的链接', async () => {
  await assert.rejects(() => assertPublicUrl('file:///etc/passwd'), /只支持 http/);
  await assert.rejects(() => assertPublicUrl('ftp://example.com/a'), /只支持 http/);
  await assert.rejects(() => assertPublicUrl('http://user:pass@example.com/'), /账号密码/);
});

test('拒绝本机域名与内网 IP 字面量', async () => {
  await assert.rejects(() => assertPublicUrl('http://localhost:4310/'), /内网|本机/);
  await assert.rejects(() => assertPublicUrl('http://127.0.0.1/'), /内网|本机/);
  await assert.rejects(() => assertPublicUrl('http://192.168.1.1/'), /内网|本机/);
  await assert.rejects(() => assertPublicUrl('http://[::1]/'), /内网|本机/);
});

test('公网 IP 字面量放行', async () => {
  const url = await assertPublicUrl('https://8.8.8.8/path');
  assert.equal(url.hostname, '8.8.8.8');
});

test('IPv6 链路本地整段与 IPv4 映射都要拦', async () => {
  // fe80::/10 覆盖 fe80–febf，只写 fe80 前缀会漏掉 febf
  for (const ip of ['fe80::abcd', 'febf::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1', '100::1']) {
    assert.equal(isBlockedIp(ip), true, `${ip} 应被拦截`);
  }
  // 映射/翻译过来的回环与内网
  for (const ip of ['::ffff:7f00:1', '::ffff:127.0.0.1', '::ffff:a00:1', '::ffff:0:0', '64:ff9b::7f00:1', '64:ff9b::a00:1']) {
    assert.equal(isBlockedIp(ip), true, `${ip}（映射/翻译地址）应被拦截`);
  }
  // 公网地址经映射/翻译过来不该被误伤
  assert.equal(isBlockedIp('::ffff:808:808'), false);
  assert.equal(isBlockedIp('64:ff9b::808:808'), false);
  await assert.rejects(() => assertPublicUrl('http://[::ffff:127.0.0.1]:8080/'), /内网|本机/);
  await assert.rejects(() => assertPublicUrl('http://[64:ff9b::a00:1]/'), /内网|本机/);
});

test('读正文阶段同样受超时约束', async () => {
  const realFetch = globalThis.fetch;
  // 只发响应头、正文一个字节都不给：旧实现拿到 header 就清了计时器，这里会一直挂住
  const hung = new ReadableStream({ start() { /* 永不产出 */ } });
  globalThis.fetch = async () => new Response(hung, { status: 200, headers: { 'content-type': 'text/html' } });
  const started = Date.now();
  try {
    await assert.rejects(() => safeFetch('http://8.8.8.8/slow', { timeoutMs: 60 }), /请求超时/);
    assert.ok(Date.now() - started < 2000, '应该在超时后立刻返回，而不是一直挂着');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('正常响应仍可读取，并带回最终地址', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('hello', { status: 200, headers: { 'content-type': 'text/plain' } });
  try {
    const res = await safeFetch('http://8.8.8.8/ok');
    assert.equal(res.text, 'hello');
    assert.equal(res.url, 'http://8.8.8.8/ok');
  } finally {
    globalThis.fetch = realFetch;
  }
});
