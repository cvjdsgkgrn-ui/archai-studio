import { describe, expect, it } from 'vitest';
import { themeSvg } from '../../packages/core/src/index.js';

describe('themeSvg', () => {
  it('linework 主题把纸感底色和旧分区色换掉', () => {
    const svg = '<rect fill="#f7f4ec"/><rect fill="#c3ccd4" stroke="#3c3c36"/>';
    expect(themeSvg(svg, 'linework')).toBe('<rect fill="#ffffff"/><rect fill="#cbd8ec" stroke="#334155"/>');
  });

  it('默认与未知主题保持原图字节', () => {
    const svg = '<rect fill="#f7f4ec"/>';
    expect(themeSvg(svg)).toBe(svg);
    expect(themeSvg(svg, 'paper')).toBe(svg);
    expect(themeSvg(svg, 'unknown')).toBe(svg);
  });
});
