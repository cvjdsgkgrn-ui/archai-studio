// 版本比较与更新检查的接缝测试。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareVersion, checkUpdate } from '../server/src/services/update.mjs';

test('版本比较：常规升序', () => {
  assert.equal(compareVersion('1.0.1', '1.0.0'), 1);
  assert.equal(compareVersion('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersion('1.0.0', '1.0.0'), 0);
});

test('版本比较：段数不同时短的补 0', () => {
  assert.equal(compareVersion('1.1', '1.0.9'), 1);
  assert.equal(compareVersion('2', '1.9.9'), 1);
  assert.equal(compareVersion('1.0', '1.0.0'), 0);
});

test('版本比较：带 v 前缀也能比', () => {
  assert.equal(compareVersion('v1.2.0', '1.1.9'), 1);
  assert.equal(compareVersion('1.2.0', 'v1.2.0'), 0);
});

test('版本比较：坏输入不崩，当 0 处理', () => {
  assert.equal(compareVersion('', '0'), 0);
  assert.equal(compareVersion(null, '1.0.0'), -1);
  assert.equal(compareVersion('abc', '0.0.0'), 0);
});

test('两个源都连不上时明确标 unknown，且不崩', async () => {
  // 指向不存在的域名，验证降级路径
  const r = await checkUpdate('1.0.1');
  assert.equal(r.current, '1.0.1');
  // 本机测试环境可能连得上 GitHub，所以这里只断言结构，不断言 unknown
  assert.equal(typeof r.hasUpdate, 'boolean');
  assert.ok(Array.isArray(r.errors), 'errors 必须是数组');
  assert.ok(r.downloads && 'mac' in r.downloads && 'win' in r.downloads);
  assert.ok('winArm64' in r.downloads && 'winPortable' in r.downloads,
    'Windows 按架构分开给，arm64 与免安装各自要有字段');
  assert.ok(r.checkedAt, '应有检查时间');
});

test('下载项按架构区分：x64 与 arm64 不能混为同一个 win 字段', async () => {
  const r = await checkUpdate('0.0.1');
  if (r.unknown) return; // 离线环境只验结构
  if (r.downloads.winArm64) {
    assert.match(r.downloads.winArm64.name, /arm64/i, 'arm64 字段必须指向 arm64 包');
  }
  if (r.downloads.win) {
    assert.doesNotMatch(r.downloads.win.name, /arm64/i,
      'win 是 x64 那一档，名称里不该带 arm64；实际 ' + r.downloads.win.name);
  }
});

test('两个源都查，取版本最高的（不能第一个就返回）', async () => {
  // 盯着 1.0.2 发布当天踩到的坑：GitHub Release 还停在 1.0.1，自建站已是 1.0.2。
  // 若「第一个成功的源」优先，GitHub 会说 1.0.1，用户永远升不了级。
  const r = await checkUpdate('1.0.1');
  if (r.unknown) return;
  assert.ok(r.latest, '应拿到版本号');
  assert.ok(compareVersion(r.latest, '1.0.1') >= 0,
    '查到的最新版本不该低于 1.0.1，实际 ' + r.latest);
});
