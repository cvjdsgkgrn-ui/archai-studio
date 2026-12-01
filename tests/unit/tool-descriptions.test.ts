import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, FORBIDDEN_SURFACES } from '@archai/core';

/**
 * 工具描述是**给模型看的纯文本**，不是给人看的 Markdown。
 *
 * 我在 Agent 页面截图上看到 `**几何估算**` 的星号原样渲染出来，才注意到这个问题：
 * 文本内容是对的、测试也过，只是界面上多了两个星号。
 * 这类缺陷只有真的看一眼界面才能发现，所以把它变成断言。
 */
describe('工具描述必须是纯文本', () => {
  it('没有任何工具描述含 Markdown 标记', () => {
    const offenders: string[] = [];
    for (const tool of AGENT_TOOLS) {
      if (/\*\*|__|`|^#{1,6}\s|\[[^\]]+\]\([^)]+\)/m.test(tool.description)) {
        offenders.push(tool.name);
      }
    }
    expect(offenders, `这些工具的描述带 Markdown：${offenders.join('、')}`).toEqual([]);
  });

  it('参数描述也不含 Markdown', () => {
    const offenders: string[] = [];
    for (const tool of AGENT_TOOLS) {
      for (const [key, param] of Object.entries(tool.parameters.properties)) {
        if (param.description && /\*\*|__|`/.test(param.description)) {
          offenders.push(`${tool.name}.${key}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('forbidden 面的说明也不含 Markdown', () => {
    for (const surface of FORBIDDEN_SURFACES) {
      expect(/\*\*|__|`/.test(surface.reason), surface.what).toBe(false);
    }
  });
});
