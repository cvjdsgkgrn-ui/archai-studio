// API 异常过滤器：把三类异常收敛成统一信封 { error: { code, message, field?, detail? } }。
//
// 只负责“异常 → 响应”的映射，不负责注册；挂到 app 上是 main.ts 的事。
// 未知异常一律折成 internal，响应里**不带堆栈**——堆栈只进日志。
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { ApiError, toEnvelope } from './error-envelope.js';

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(err: unknown, host: ArgumentsHost): void {
    const reply = host.switchToHttp().getResponse<FastifyReply>();

    // 业务异常：code/field/detail 由 toEnvelope 决定，status 用异常自带的。
    if (err instanceof ApiError) {
      reply.status(err.status).send(toEnvelope(err));
      return;
    }

    // Nest 内置异常（ValidationPipe/NotFound 等）：保留状态码，code 稳定可判别。
    if (err instanceof HttpException) {
      const status = err.getStatus();
      reply.status(status).send({ error: { code: `http_${status}`, message: err.message } });
      return;
    }

    // 其它异常：不暴露原始 message 与 stack。
    console.error('[api-error]', err);
    reply.status(500).send({ error: { code: 'internal', message: 'Internal error' } });
  }
}
