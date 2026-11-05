// 网络安全边界测试：内网/回环地址必须拦截。
import test from 'node:test';
import assert from 'node:assert/strict';

const { isBlockedIp, assertPublicUrl } = await import('../server/src/security/net.mjs');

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
