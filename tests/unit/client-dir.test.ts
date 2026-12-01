import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { resolveClientDir } from '../../packages/api/src/modules/static/mount-static.js';

/**
 * 前端产物目录的优先级。
 *
 * 我一开始把 legacy 的 client/ 排在前面，结果 npm start 起来的
 * 是「新后端 + 旧界面」—— 界面上能点能看，交付的却是半成品。
 * 这类错误的特征：所有接口都对、所有测试都绿，只有人打开页面才看得出来。
 */
function tempRoot(): string {
  return mkdtempSync(path.join(tmpdir(), 'archai-clientdir-'));
}

describe('前端产物目录优先级', () => {
  it('新栈产物存在时优先用它，即使 legacy client/ 也在', () => {
    const root = tempRoot();
    mkdirSync(path.join(root, 'client'), { recursive: true });
    writeFileSync(path.join(root, 'client', 'index.html'), 'legacy');
    mkdirSync(path.join(root, 'packages', 'web', 'dist'), { recursive: true });
    writeFileSync(path.join(root, 'packages', 'web', 'dist', 'index.html'), 'new');

    delete process.env.ARCHAI_CLIENT_DIR;
    expect(resolveClientDir(root)).toBe(path.join(root, 'packages', 'web', 'dist'));
  });

  it('新栈产物不存在时回落到 legacy', () => {
    const root = tempRoot();
    mkdirSync(path.join(root, 'client'), { recursive: true });
    writeFileSync(path.join(root, 'client', 'index.html'), 'legacy');

    delete process.env.ARCHAI_CLIENT_DIR;
    expect(resolveClientDir(root)).toBe(path.join(root, 'client'));
  });

  it('ARCHAI_CLIENT_DIR 显式覆盖优先于两者', () => {
    const root = tempRoot();
    mkdirSync(path.join(root, 'packages', 'web', 'dist'), { recursive: true });
    writeFileSync(path.join(root, 'packages', 'web', 'dist', 'index.html'), 'new');

    process.env.ARCHAI_CLIENT_DIR = '/custom/dir';
    expect(resolveClientDir(root)).toBe('/custom/dir');
    delete process.env.ARCHAI_CLIENT_DIR;
  });
});
