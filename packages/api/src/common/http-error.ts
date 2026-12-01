// HTTP 错误：与 legacy http.mjs 的 HttpError 同形，
// 让 NestJS 的异常过滤器能按 statusCode 出 JSON，前端不用改解析。
export class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'HttpError';
  }
}

export function badRequest(message: string): HttpError {
  return new HttpError(400, message);
}

export function notFound(message: string): HttpError {
  return new HttpError(404, message);
}
