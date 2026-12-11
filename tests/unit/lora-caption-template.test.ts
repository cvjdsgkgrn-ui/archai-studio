import { describe, expect, it } from 'vitest';
import { captionFor } from '../../packages/core/src/lora/caption-template.js';

/** 所有 caption 都必须带的触发词前缀，训练侧靠它识别 archai_studio_ui 风格。 */
const CAPTION_PREFIX = 'archai_studio_ui,';

/** 未知文件名使用的通用模板。 */
const GENERIC_CAPTION =
  'archai_studio_ui, architectural reference image with a clean studio presentation';

/**
 * 每个类别关键词一条用例：文件名里的 token 命中哪个关键词，
 * 就应得到对应模板——以 archai_studio_ui, 开头，并包含该类别的英文词。
 */
const KEYWORD_CASES: readonly (readonly [fileName: string, categoryWord: string])[] = [
  ['cover-hero.png', 'cover'],
  ['unit-zoning.diagram.png', 'zoning'],
  ['site-zone-map.png', 'zoning'],
  ['massing-study.jpg', 'massing'],
  ['site-plan.webp', 'site'],
  ['agent-avatar.png', 'agent'],
  ['style-reference.jpeg', 'style'],
  ['chain-flow.png', 'chain'],
  ['project-overview.png', 'project'],
];

describe('captionFor（训练图文件名 → caption 模板）', () => {
  it.each(KEYWORD_CASES)('%s 命中 %s 模板', (fileName, categoryWord) => {
    const caption = captionFor(fileName);

    expect(caption).toMatch(new RegExp(`^${CAPTION_PREFIX}.*\\b${categoryWord}\\b`));
  });

  it('未知文件名回落到通用模板', () => {
    expect(captionFor('misc-notes.png')).toBe(GENERIC_CAPTION);
  });
});
