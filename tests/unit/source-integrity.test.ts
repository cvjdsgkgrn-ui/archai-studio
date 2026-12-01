import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const SOURCES = [
  'packages/api/src/common/net-guard.ts',
  'packages/api/src/modules/attachment/attachment.service.ts',
  'packages/api/src/modules/attachment/pdftext.ts',
  'packages/api/src/modules/debate/debate.service.ts',
];

function read(rel: string): string {
  return readFileSync(path.join(process.cwd(), rel), 'utf8');
}

/**
 * 源码完整性检查。
 *
 * 为什么需要：用模板字符串生成 TS 源码时，反斜杠会被当成转义序列吃掉：
 * 正则里的 \\d 退化成 d、\\. 退化成 .。生成的正则仍然能编译、部分测试也可能照样过，
 * 只是匹配范围悄悄地全错了 —— 这类损坏只有读源码本身才能发现。
 */
describe('源码转义完整性', () => {
  it('net-guard 的内嵌 IPv4 正则保留着反斜杠', () => {
    const text = read('packages/api/src/common/net-guard.ts');
    // 必须是带反斜杠的形式：\d{1,3}(?:\.\d{1,3}){3}
    expect(text).toContain(String.raw`(?:` + String.raw`\.` + String.raw`\d{1,3}){3}`);
    // 被吃掉反斜杠的坏形必须不存在
    expect(text).not.toContain('/(d{1,3}(?:.d{1,3}){3})$/');
  });

  it('net-guard 的十六进制段正则保留着反斜杠', () => {
    const text = read('packages/api/src/common/net-guard.ts');
    expect(text).toContain(String.raw`/^[0-9a-f]{1,4}$/`);
  });

  it('没有双美元痕迹（模板串被多吃一层的特征）', () => {
    for (const rel of SOURCES) {
      expect(read(rel), rel).not.toContain('$' + '${');
    }
  });
});
