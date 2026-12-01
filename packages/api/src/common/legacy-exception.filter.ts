// 统一错误过滤器：把异常转成 **legacy 的响应形状** { error, code, details? }。
//
// 为什么必须这样：前端所有错误提示读的都是 body.error。
// 用 Nest 默认的 { statusCode, message } 会让每个 toast 变成 "undefined"，
// 而且不会报错——这是最难查的一类回归。
//
// 来源：server/src/app.mjs:85 的 sendJson 形状。
import { Catch, type ArgumentsHost } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { HttpError } from './http-error.js';

interface AiLikeError {
  status?: number;
  message?: string;
  code?: string;
  details?: unknown;
}

@Catch()
export class LegacyShapeExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();
    const err = exception as AiLikeError;

    // legacy 也接受任何带 status(400..599) 的错误（AiError：402 额度、429 限流、401 令牌）。
    // 只认 HttpError 会把这些全变成 500，前端就没法给针对性提示。
    const isHttpError = exception instanceof HttpError;
    const statusFromField =
      typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : null;
    const status = isHttpError ? exception.statusCode : (statusFromField ?? 500);
    const known = isHttpError || statusFromField !== null;

    // Nest 内置异常（ValidationPipe 等）带 getStatus()
    const nestStatus =
      typeof (exception as { getStatus?: () => number })?.getStatus === 'function'
        ? (exception as { getStatus: () => number }).getStatus()
        : null;
    const finalStatus = isHttpError || statusFromField ? status : (nestStatus ?? 500);

    const message = known
      ? String(err?.message ?? '')
      : finalStatus < 500
        ? String(err?.message ?? '请求有误')
        : '服务器内部错误';

    if (finalStatus >= 500) {
      console.error('[error]', exception);
    }

    reply.status(finalStatus).send({
      error: message,
      code: err?.code || (finalStatus === 500 ? 'internal' : 'error'),
      ...(err?.details ? { details: err.details } : {}),
    });
  }
}