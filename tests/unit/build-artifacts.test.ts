import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * 构建产物完整性。
 *
 * 这条测试存在的原因：`tsc -b` 靠 .tsbuildinfo 判断要不要重建。
 * 删掉 dist 但留下 tsbuildinfo 时，tsc 认为产物已是最新，**静默什么也不做** ——
 * 退出码 0、dist 为空，接着 vite 报「failed to resolve import @archai/core」。
 *
 * 所以断言的不是「构建能跑」，而是「跑完之后该在的文件真的在」。
 */
const ARTIFACTS = [
  'packages/core/dist/index.js',
  'packages/core/dist/index.d.ts',
  'packages/api/dist/main.js',
  'packages/web/dist/index.html',
];

function readScripts(): Record<string, string> {
  const pkg = JSON.parse(readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  return pkg.scripts;
}

describe('构建产物完整性', () => {
  it('三个包的关键产物都存在', () => {
    const missing = ARTIFACTS.filter((rel) => !existsSync(path.join(process.cwd(), rel)));
    expect(missing, `缺少产物，先跑 npm run build：${missing.join('、')}`).toEqual([]);
  });

  it('npm start 不要求用户先手动 build', () => {
    // 克隆下来直接 npm start 就应该能跑起来
    expect(readScripts().prestart).toBe('npm run build');
  });

  it('build 前置 clean，避免 tsbuildinfo 让 tsc 跳过重建', () => {
    expect(readScripts().build).toContain('npm run clean');
    expect(readScripts().clean).toBeTruthy();
  });
});
