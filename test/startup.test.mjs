// 启动健壮性：数据库损坏与目录不可写要给「人话 + 怎么修」，不能甩 JS 堆栈。
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const MAIN = path.resolve('server/src/main.mjs');
const DB = path.resolve('server/src/db.mjs');

function runNode(args, env) {
  try {
    const out = execFileSync(process.execPath, args, {
      env: { ...process.env, ...env },
      encoding: 'utf8',
      timeout: 10000,
    });
    return { ok: true, out, err: '' };
  } catch (e) {
    return { ok: false, out: e.stdout || '', err: e.stderr || '' };
  }
}

const clean = (s) => s.split('\n').filter((l) => l && !/ExperimentalWarning|trace-warnings/.test(l)).join('\n');

test('数据库文件损坏：给出人话与恢复路径，不是裸堆栈', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-bad-db-'));
  writeFileSync(path.join(dir, 'archai.sqlite'), 'NOT A SQLITE FILE');

  const result = runNode([MAIN], { ARCHAI_DATA_DIR: dir, ARCHAI_PORT: '0' });
  assert.equal(result.ok, false, '损坏的库不该启动成功');
  const output = clean(result.err + result.out);

  assert.match(output, /数据库文件损坏/, '应指出是库文件损坏');
  assert.match(output, /从备份恢复/, '应给出恢复路径');
  assert.ok(!/at ModuleJob\.run|at async/.test(output), '不该出现 JS 堆栈');
});

test('数据目录不可写：指出换目录的办法', () => {
  const result = runNode(
    ['--input-type=module', '-e', `await import(${JSON.stringify(DB)})`],
    { ARCHAI_DATA_DIR: '/root/nope/archai-test' },
  );
  assert.equal(result.ok, false);
  const output = clean(result.err + result.out);
  assert.match(output, /无法创建数据目录/, '应指出目录建不了');
  assert.match(output, /ARCHAI_DATA_DIR=/, '应给出换目录的办法');
});

test('用旧版本打开新版本写的库：拒绝启动，不静默写坏', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-future-db-'));
  // 造一个「未来版本」的库：本程序只认到 v2
  const seed = `
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(${JSON.stringify(path.join(dir, 'archai.sqlite'))});
    db.exec('PRAGMA user_version = 9');
    db.close();
  `;
  const seeded = runNode(['--input-type=module', '-e', seed], {});
  assert.equal(seeded.ok, true, seeded.err);

  const result = runNode(['--input-type=module', '-e', `await import(${JSON.stringify(DB)})`], {
    ARCHAI_DATA_DIR: dir,
  });
  assert.equal(result.ok, false, '旧版本不该打开更新的库');
  const output = clean(result.err + result.out);
  assert.match(output, /更新版本的程序写的/, '应说明是本程序太旧');
  assert.match(output, /ARCHAI_DATA_DIR=/, '应给出换目录的办法');
});

test('health 返回真实数据目录，设置页不必写死 server/data', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-health-'));
  const script = `
    const { startServer } = await import(${JSON.stringify(path.resolve('server/src/app.mjs'))});
    const s = startServer({ port: 0, host: '127.0.0.1' });
    await new Promise((r) => s.once('listening', r));
    const res = await fetch('http://127.0.0.1:' + s.address().port + '/api/v1/health');
    const body = await res.json();
    console.log(JSON.stringify({ dataDir: body.dataDir }));
    s.close();
  `;
  const result = runNode(['--input-type=module', '-e', script], { ARCHAI_DATA_DIR: dir });
  assert.equal(result.ok, true, result.err);
  const line = result.out.trim().split('\n').pop();
  const body = JSON.parse(line);
  assert.equal(body.dataDir, dir, 'health.dataDir 应是真实路径');
});
