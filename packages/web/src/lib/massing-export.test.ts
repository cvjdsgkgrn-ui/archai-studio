import { describe, expect, it } from 'vitest';
import { buildBridgeCommands, formatBytes } from './massing-export.js';

describe('massing-export', () => {
  it('buildBridgeCommands 生成与 bridge/README.md 一致的命令并清洗文件名', () => {
    const cmds = buildBridgeCommands(3, 'kunqu theater/v1');
    expect(cmds.selfcheck3dm).toBe('PYTHONPATH=bridge .venv/bin/python -m bridge.selfcheck 3');
    expect(cmds.mcpServer).toBe('PYTHONPATH=bridge .venv/bin/python -m archai_bridge.mcp_server');
    expect(cmds.grasshopperPkg).toContain('source.load_project(3)');
    expect(cmds.grasshopperPkg).toContain("'kunqu-theater-v1'");
  });

  it('formatBytes 正确格式化字节数', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(1024 * 1024 * 1.5)).toBe('1.50 MB');
  });
});
