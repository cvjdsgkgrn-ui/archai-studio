import { describe, expect, it } from 'vitest';
import { buildLoraRequest } from '../../packages/core/src/lora/inference-request.js';

/** 必填字段之外一律省略，所有可选字段都走默认值。 */
const MINIMAL_OPTS = {
  prompt: 'a quiet courtyard house, studio render',
  lora_name: 'archai_studio_ui_v1',
} as const;

/**
 * 默认值直接写死在用例里，不回读 LORA_REQUEST_DEFAULTS：
 * 常量被顺手改动时这条用例必须红，提醒改契约之前先想清楚。
 */
const DEFAULT_REQUEST = {
  negative_prompt: '',
  lora_weight: 0.8,
  steps: 28,
  cfg: 7,
  width: 1024,
  height: 1024,
  seed: 0,
} as const;

/** 捕获同步抛错并校验消息同时带上字段名与收到的值；没抛错则 message 为空、断言失败。 */
function expectThrowMessage(fn: () => unknown, ...patterns: readonly RegExp[]): void {
  let message = '';
  try {
    fn();
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message).not.toBe('');
  for (const pattern of patterns) {
    expect(message).toMatch(pattern);
  }
}

describe('buildLoraRequest（LoRA 推理请求构造）', () => {
  it('省略可选字段时全部取默认值', () => {
    const request = buildLoraRequest({ ...MINIMAL_OPTS });

    expect(request).toEqual({
      prompt: MINIMAL_OPTS.prompt,
      lora_name: MINIMAL_OPTS.lora_name,
      ...DEFAULT_REQUEST,
    });
  });

  it('lora_weight 传 1.5 越界抛错', () => {
    expectThrowMessage(
      () => buildLoraRequest({ ...MINIMAL_OPTS, lora_weight: 1.5 }),
      /lora_weight/,
      /1\.5/,
    );
  });

  it('steps 传 5 低于下限抛错', () => {
    expectThrowMessage(() => buildLoraRequest({ ...MINIMAL_OPTS, steps: 5 }), /steps/, /收到 5$/);
  });

  it('width 传 300 抛错', () => {
    // 300 落在 256–2048 区间内，但 300 % 8 !== 0，命中 8 倍数对齐校验。
    expectThrowMessage(() => buildLoraRequest({ ...MINIMAL_OPTS, width: 300 }), /width/, /300/);
  });

  it('合法入参 width 原样透传', () => {
    const request = buildLoraRequest({ ...MINIMAL_OPTS, width: 768 });

    expect(request.width).toBe(768);
    expect(request.height).toBe(DEFAULT_REQUEST.height);
  });
});
