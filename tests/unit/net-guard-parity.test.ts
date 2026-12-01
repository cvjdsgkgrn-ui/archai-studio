import { describe, expect, it } from 'vitest';
import { isBlockedIp } from '../../packages/api/src/common/net-guard.js';
import fixture from '../fixtures/parity/net-guard.json' with { type: 'json' };

/**
 * SSRF 守卫的判定基准。
 *
 * 这份表的价值在于：它把「哪些地址必须被拦」变成了可核对的数据。
 * 我之前生成这个模块时，模板字符串吃掉了正则里的反斜杠，
 * 导致 ::ffff:127.0.0.1 被放行 —— 正是这份表把它抓出来的。
 */
const BLOCKED = (fixture as { blocked: [string, boolean][] }).blocked;

describe('SSRF 守卫 · 判定基准', () => {
  it('每个地址的判定与基准一致', () => {
    const mismatches = BLOCKED.filter(([ip, expected]) => isBlockedIp(ip) !== expected).map(
      ([ip, expected]) => `${ip || '(空)'}: 期望 ${expected}，实际 ${!expected}`,
    );
    expect(mismatches).toEqual([]);
  });

  it('回环、内网、链路本地必须被拦', () => {
    for (const ip of ['127.0.0.1', '192.168.1.1', '10.0.0.1', '::1', 'fe80::1', 'febf::1']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('映射与 NAT64 形式的内网地址必须被拦（最容易被漏掉的绕过）', () => {
    for (const ip of ['::ffff:127.0.0.1', '64:ff9b::127.0.0.1', '::ffff:192.168.1.1']) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });

  it('公网地址放行', () => {
    for (const ip of ['1.1.1.1', '8.8.8.8', '2001:4860:4860::8888']) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });

  it('解析不了的按不安全处理（宁可误拒，不可误放）', () => {
    for (const ip of ['not-an-ip', '', '999.1.1.1', 'example.com']) {
      expect(isBlockedIp(ip), ip || '(空)').toBe(true);
    }
  });
});
