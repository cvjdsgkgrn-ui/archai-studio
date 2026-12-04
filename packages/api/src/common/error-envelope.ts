// 统一错误信封：把内部异常收敛成一个稳定、可判别的 JSON 形状。
//
// 约定：调用方只按 error.code 分支，不解析 message 文案。
// 未知异常一律折成 internal，且**不带堆栈**——堆栈只进日志，不进响应。

export const ERROR_CODES = {
  invalid_input: 'invalid_input',
  not_found: 'not_found',
  conflict: 'conflict',
  internal: 'internal',
} as const;

// 已知 code 的默认 HTTP 状态；未登记的 code 按 400 处理，避免误报成服务端故障。
const DEFAULT_STATUS: Record<string, number> = {
  [ERROR_CODES.invalid_input]: 400,
  [ERROR_CODES.not_found]: 404,
  [ERROR_CODES.conflict]: 409,
  [ERROR_CODES.internal]: 500,
};

interface ApiErrorOptions {
  status?: number;
  field?: string;
  detail?: unknown;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly field?: string;
  readonly detail?: unknown;

  constructor(code: string, message: string, opts: ApiErrorOptions = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = opts.status ?? DEFAULT_STATUS[code] ?? 400;
    this.field = opts.field;
    this.detail = opts.detail;
  }
}

interface ErrorBody {
  code: string;
  message: string;
  field?: string;
  detail?: unknown;
}

interface ApiErrorEnvelope {
  error: ErrorBody;
}

/**
 * 把任意异常转成响应信封。
 * 只有 ApiError 的信息会外泄；其他异常一律 `{ code: 'internal', message: 'Internal error' }`，
 * 原始 message 与 stack 留在日志里，不出现在响应里。
 */
export function toEnvelope(err: unknown): ApiErrorEnvelope {
  if (err instanceof ApiError) {
    const body: ErrorBody = { code: err.code, message: err.message };
    if (err.field !== undefined) body.field = err.field;
    if (err.detail !== undefined) body.detail = err.detail;
    return { error: body };
  }
  return { error: { code: ERROR_CODES.internal, message: 'Internal error' } };
}
