// LoRA 推理请求的构造器：把调用方参数补默认值、做范围校验，产出请求体。
//
// 为什么不在这里发 HTTP：core 是纯算法层，禁止任何 IO（见 src/index.ts）。
// 真正请求本地推理服务由 API 层负责，本模块只保证「交给网络的那份参数一定合法」，
// 同样的输入永远得到同样的输出，可以直接单测。

/** 调用本地推理服务的请求体。字段名与推理服务契约一致，不做 camelCase 转换。 */
export interface LoraRequest {
  readonly prompt: string;
  readonly negative_prompt: string;
  readonly lora_name: string;
  readonly lora_weight: number;
  readonly steps: number;
  readonly cfg: number;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
}

/** 构造入参：prompt 与 lora_name 必填，其余省略即取默认值。 */
export interface BuildLoraRequestOptions {
  readonly prompt: string;
  readonly lora_name: string;
  readonly negative_prompt?: string;
  readonly lora_weight?: number;
  readonly steps?: number;
  readonly cfg?: number;
  readonly width?: number;
  readonly height?: number;
  readonly seed?: number;
}

/** 各字段默认值。集中在常量里，调用方做表单回显时可以直接复用。 */
export const LORA_REQUEST_DEFAULTS = {
  negativePrompt: '',
  loraWeight: 0.8,
  steps: 28,
  cfg: 7,
  width: 1024,
  height: 1024,
  seed: 0,
} as const;

/** 校验边界，导出给上层做提示文案时复用，避免两处写死不同数字。 */
export const LORA_REQUEST_LIMITS = {
  loraWeight: [0, 1] as const,
  steps: [10, 60] as const,
  cfg: [1, 15] as const,
  size: [256, 2048] as const,
  /** 宽高必须是它的整数倍（扩散模型要按潜空间下采样倍数对齐）。 */
  sizeStep: 8,
} as const;

/** 统一的数值越界报错：消息里带上字段名与收到的值，方便上层直接抛给用户。 */
function assertInRange(name: string, value: number, min: number, max: number): void {
  if (!Number.isFinite(value)) {
    throw new Error(`${name} 必须是有限数字，收到 ${String(value)}`);
  }
  if (value < min || value > max) {
    throw new Error(`${name} 必须在 ${min}–${max} 之间，收到 ${value}`);
  }
}

function assertInteger(name: string, value: number): void {
  if (!Number.isInteger(value)) {
    throw new Error(`${name} 必须是整数，收到 ${String(value)}`);
  }
}

/**
 * 构造请求体。
 *
 * 校验顺序：必填 → 权重 → 步数 → CFG → 宽高；任一不合法立刻抛错，
 * 不做「悄悄夹到边界」的兜底，免得上层以为参数生效了实际没有。
 */
export function buildLoraRequest(opts: BuildLoraRequestOptions): LoraRequest {
  const prompt = opts.prompt.trim();
  if (prompt.length === 0) {
    throw new Error('prompt 不能为空');
  }

  const loraName = opts.lora_name.trim();
  if (loraName.length === 0) {
    throw new Error('lora_name 不能为空');
  }

  const negativePrompt = (opts.negative_prompt ?? LORA_REQUEST_DEFAULTS.negativePrompt).trim();

  const loraWeight = opts.lora_weight ?? LORA_REQUEST_DEFAULTS.loraWeight;
  assertInRange('lora_weight', loraWeight, ...LORA_REQUEST_LIMITS.loraWeight);

  const steps = opts.steps ?? LORA_REQUEST_DEFAULTS.steps;
  assertInteger('steps', steps);
  assertInRange('steps', steps, ...LORA_REQUEST_LIMITS.steps);

  const cfg = opts.cfg ?? LORA_REQUEST_DEFAULTS.cfg;
  assertInRange('cfg', cfg, ...LORA_REQUEST_LIMITS.cfg);

  const width = opts.width ?? LORA_REQUEST_DEFAULTS.width;
  const height = opts.height ?? LORA_REQUEST_DEFAULTS.height;
  for (const [name, value] of [
    ['width', width],
    ['height', height],
  ] as const) {
    assertInRange(name, value, ...LORA_REQUEST_LIMITS.size);
    if (value % LORA_REQUEST_LIMITS.sizeStep !== 0) {
      throw new Error(`${name} 必须是 ${LORA_REQUEST_LIMITS.sizeStep} 的倍数，收到 ${value}`);
    }
  }

  // seed 不设上下界：多数本地推理服务用负数表示随机种子，语义交给下游解释。
  const seed = opts.seed ?? LORA_REQUEST_DEFAULTS.seed;
  assertInteger('seed', seed);

  return {
    prompt,
    negative_prompt: negativePrompt,
    lora_name: loraName,
    lora_weight: loraWeight,
    steps,
    cfg,
    width,
    height,
    seed,
  };
}
