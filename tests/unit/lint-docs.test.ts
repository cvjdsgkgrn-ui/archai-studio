import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { lintFile } from '../../scripts/lint-docs.mjs';

/**
 * scripts/lint-docs.mjs 的三条核心规则（只测导出函数 lintFile，不起 CLI）：
 * 1. 首个非空行是 # 标题 → 通过；不是标题 → [标题]；
 * 2. 围栏代码块带语言标注 → 通过；裸 ``` → [代码块语言]；
 * 3. 块与块之间漏空行 → [段落空行]；有空行 → 不报。
 *
 * 夹具落在 os.tmpdir()，跑完即删，不碰仓库。
 */
const TMP_DIR = mkdtempSync(join(tmpdir(), 'archai-lint-docs-'));

afterAll(() => {
  rmSync(TMP_DIR, { recursive: true, force: true });
});

function fixture(name: string, content: string): string {
  const file = join(TMP_DIR, name);
  writeFileSync(file, content, 'utf8');
  return file;
}

function rules(abs: string): string[] {
  return lintFile(abs).issues.map((issue) => issue.rule);
}

describe('lint-docs', () => {
  it('标题、语言标注、空行都合规：零问题', () => {
    const result = lintFile(
      fixture(
        'good.md',
        '# 文档标题\n\n第一段正文。\n\n```ts\nexport const x = 1;\n```\n\n- 列表项一\n- 列表项二\n',
      ),
    );
    expect(result.issues).toEqual([]);
  });

  describe('规则 1：首行标题', () => {
    it('有标题：不报 [标题]', () => {
      expect(rules(fixture('has-title.md', '# 文档标题\n\n正文。\n'))).not.toContain('标题');
    });

    it('无标题：报 [标题] 且指向首个非空行', () => {
      const result = lintFile(fixture('no-title.md', '\n正文先出现。\n\n# 后置标题不能补位\n'));
      const titleIssues = result.issues.filter((issue) => issue.rule === '标题');
      expect(titleIssues).toHaveLength(1);
      expect(titleIssues[0].line).toBe(2);
      expect(titleIssues[0].detail).toContain('首行不是 # 标题');
    });

    it('空文件：报 [标题]', () => {
      const result = lintFile(fixture('empty.md', ''));
      expect(result.issues).toEqual([
        expect.objectContaining({ line: 1, rule: '标题', detail: expect.stringContaining('空文件') }),
      ]);
    });
  });

  describe('规则 2：代码块语言标注', () => {
    it('有语言标注：不报 [代码块语言]', () => {
      expect(rules(fixture('tagged.md', '# 文档标题\n\n```ts\nconst x = 1;\n```\n'))).not.toContain(
        '代码块语言',
      );
    });

    it('裸围栏：报 [代码块语言]', () => {
      const result = lintFile(fixture('untagged.md', '# 文档标题\n\n```\n纯文本内容\n```\n'));
      const langIssues = result.issues.filter((issue) => issue.rule === '代码块语言');
      expect(langIssues).toHaveLength(1);
      expect(langIssues[0].detail).toContain('缺少语言标注');
    });
  });

  describe('规则 3：块之间空行', () => {
    it('标题后紧跟段落：报 [段落空行]', () => {
      const result = lintFile(fixture('tight.md', '# 文档标题\n正文紧跟标题\n'));
      const blankIssues = result.issues.filter((issue) => issue.rule === '段落空行');
      expect(blankIssues).toHaveLength(1);
      expect(blankIssues[0].detail).toContain('标题与段落之间没有空行');
    });

    it('段落与列表之间空行缺失：报 [段落空行]', () => {
      const result = lintFile(fixture('tight-list.md', '# 文档标题\n\n说明段落。\n- 列表项\n'));
      const blankIssues = result.issues.filter((issue) => issue.rule === '段落空行');
      expect(blankIssues).toHaveLength(1);
      expect(blankIssues[0].detail).toContain('段落与列表之间没有空行');
    });

    it('空行齐备：不报 [段落空行]', () => {
      expect(rules(fixture('spaced.md', '# 文档标题\n\n说明段落。\n\n- 列表项\n'))).not.toContain(
        '段落空行',
      );
    });
  });
});
