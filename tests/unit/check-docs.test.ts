import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkFile } from '../../scripts/check-docs.mjs';

/**
 * scripts/check-docs.mjs 的三条核心规则（只测导出函数，不起 CLI）：
 * 1. 首个非空行是 # 标题 → 通过；
 * 2. 首个非空行不是标题 → [标题]；
 * 3. packages / site 的具体路径在仓库根下不存在 → [路径]。
 *
 * 夹具落在 os.tmpdir()，跑完即删，不碰仓库；路径仍按仓库根解析。
 */
const TMP_DIR = mkdtempSync(join(tmpdir(), 'archai-check-docs-'));

afterAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
});

function fixture(name: string, content: string): string {
  const file = join(TMP_DIR, name);
  writeFileSync(file, content, 'utf8');
  return file;
}

describe('check-docs', () => {
  it('有标题且引用真实路径：通过', () => {
    const result = checkFile(
      fixture('good.md', '# 文档标题\n\n入口见 packages/core/src/index.ts。\n'),
    );
    expect(result.issues).toEqual([]);
  });

  it('首个非空行不是标题：标记 [标题]', () => {
    const result = checkFile(
      fixture('no-title.md', '正文先出现。\n\n# 后置标题不能补位\n'),
    );
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ line: 1, rule: '标题' });
    expect(result.issues[0].detail).toContain('首行不是 # 标题');
  });

  it('引用不存在的 packages 路径：标记 [路径]', () => {
    const result = checkFile(
      fixture('bad-path.md', '# 文档标题\n\n见 packages/__check_docs_missing__/nope.ts\n'),
    );
    const pathIssues = result.issues.filter((issue) => issue.rule === '路径');
    expect(pathIssues).toHaveLength(1);
    expect(pathIssues[0].detail).toContain('packages/__check_docs_missing__/nope.ts');
  });
});
