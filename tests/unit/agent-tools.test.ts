import { describe, expect, it } from 'vitest';
import {
  AGENT_TOOLS,
  FORBIDDEN_SURFACES,
  TIER_SUBSET_OK,
  TOOL_NAMES,
  TOOL_TIERS,
  findTool,
  gateToolCall,
  toolsByTier,
  CAPABILITY_TIERS,
} from '@archai/core';

describe('Agent 工具契约', () => {
  it('工具名唯一（重复会让闸门永远只命中第一个）', () => {
    expect(new Set(TOOL_NAMES).size).toBe(TOOL_NAMES.length);
  });

  it('每个工具都有非空 description 与合规 parameters', () => {
    for (const tool of AGENT_TOOLS) {
      expect(tool.description.length, tool.name).toBeGreaterThan(10);
      expect(tool.parameters.type).toBe('object');
      for (const key of tool.parameters.required) {
        expect(tool.parameters.properties, `${tool.name} 的 required「${key}」没有对应属性`).toHaveProperty(key);
      }
      for (const [key, param] of Object.entries(tool.parameters.properties)) {
        expect(['integer', 'string', 'boolean', 'number'], `${tool.name}.${key}`).toContain(param.type);
      }
    }
  });

  it('没有任何工具挂 forbidden 档 —— 第四级不存在入口', () => {
    const tiers = new Set(AGENT_TOOLS.map((t) => t.tier));
    expect(tiers.has('forbidden' as never)).toBe(false);
    for (const tier of tiers) {
      expect(TOOL_TIERS).toContain(tier);
    }
  });

  it('四档清单仍然完整（含 forbidden），工具档位是它的真子集', () => {
    // 「档位有四级」与「工具只能挂前三档」是两件事，两者都要成立
    expect(CAPABILITY_TIERS).toEqual(['read', 'compute', 'write-data', 'forbidden']);
    expect(TOOL_TIERS).toEqual(['read', 'compute', 'write-data']);
    expect(TIER_SUBSET_OK).toBe(true);
  });

  it('三档都有实际工具（不能有只声明不使用的档位）', () => {
    for (const tier of TOOL_TIERS) {
      expect(toolsByTier(tier).length, tier).toBeGreaterThan(0);
    }
  });

  it('闸门：未知工具被拒，且拒绝信息里列出可用工具', () => {
    const out = gateToolCall('rm_rf');
    expect(out.allowed).toBe(false);
    if (!out.allowed) {
      expect(out.reason).toContain('没有名为「rm_rf」的工具');
      expect(out.reason).toContain('compute_zoning');
    }
  });

  it('闸门：只读模式下 write-data 被拒，compute/read 放行', () => {
    const write = gateToolCall('save_zoning', { allowWrite: false });
    expect(write.allowed).toBe(false);
    if (!write.allowed) expect(write.reason).toContain('只读模式');

    expect(gateToolCall('compute_zoning', { allowWrite: false }).allowed).toBe(true);
    expect(gateToolCall('get_project', { allowWrite: false }).allowed).toBe(true);
  });

  it('闸门：默认允许写（不传 allowWrite 时不被拦）', () => {
    expect(gateToolCall('save_zoning').allowed).toBe(true);
  });

  it('forbidden 面必须写清「为什么没有」，不只是列名字', () => {
    expect(FORBIDDEN_SURFACES.length).toBeGreaterThan(0);
    for (const surface of FORBIDDEN_SURFACES) {
      expect(surface.what.length).toBeGreaterThan(0);
      expect(surface.examples.length).toBeGreaterThan(0);
      expect(surface.reason.length, surface.what).toBeGreaterThan(10);
    }
  });

  it('算法常量被明确列为 forbidden（对照用户原话：不改算法）', () => {
    const text = JSON.stringify(FORBIDDEN_SURFACES);
    expect(text).toContain('ZONE_PALETTE');
    expect(text).toContain('GROUP_DEFS');
  });

  it('compute 类工具不写库（按名字约定检查，防止误标档位）', () => {
    for (const tool of toolsByTier('compute')) {
      expect(tool.name.startsWith('save_'), `${tool.name} 名字是 save_ 却标成 compute`).toBe(false);
    }
    for (const tool of toolsByTier('write-data')) {
      const writes = tool.name.startsWith('save_') || tool.name.startsWith('append_');
      expect(writes, `${tool.name} 标成 write-data 但名字看不出写操作`).toBe(true);
    }
  });

  it('findTool 命中与未命中', () => {
    expect(findTool('get_project')?.tier).toBe('read');
    expect(findTool('nope')).toBeUndefined();
  });
});
