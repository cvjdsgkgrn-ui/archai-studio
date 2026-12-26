// 管理员鉴权守卫：保护本机系统级配置写入（如 settings.json、内网自定义地图图源、上游探测）。
//
// 两种运行模式：
// 1. 配置了 ARCHAI_ADMIN_TOKEN（推荐用于共享/局域网部署）：
//    所有受保护接口必须携带匹配的 X-Archai-Admin-Token 或 Authorization: Bearer <token>，
//    缺令牌返回 401，令牌不匹配返回 403。
// 2. 未配置 ARCHAI_ADMIN_TOKEN（单人本机桌面默认模式）：
//    仅放行本机回环地址（127.0.0.1 / ::1）；非回环来源直接拒绝（403），
//    防止放开监听到局域网后被他人匿名改写系统设置或注入内网代理地址。
import { createHash, timingSafeEqual } from 'node:crypto';
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { HttpError } from './http-error.js';

export const ADMIN_TOKEN_HEADER = 'x-archai-admin-token';

const LOOPBACK_IPV4_RE = /^(?:::ffff:)?127\.(?:\d{1,3}\.){2}\d{1,3}$/;

export function isAdminAuthRequired(): boolean {
  return Boolean(process.env.ARCHAI_ADMIN_TOKEN?.trim());
}

export function isLoopbackIp(ip: string | undefined): boolean {
  const normalized = String(ip ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return normalized === '::1' || normalized === 'localhost' || LOOPBACK_IPV4_RE.test(normalized);
}

export function extractAdminToken(headers: Record<string, unknown> | undefined): string {
  if (!headers) return '';
  const direct = headers[ADMIN_TOKEN_HEADER];
  if (typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  const auth = headers.authorization;
  if (typeof auth === 'string') {
    const match = auth.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return '';
}

function safeTokenEquals(actual: string, expected: string): boolean {
  const actualDigest = createHash('sha256').update(actual, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(actualDigest, expectedDigest);
}

export interface AdminRequestLike {
  headers?: Record<string, unknown>;
  ip?: string;
  socket?: { remoteAddress?: string };
}

export function assertAdminAccess(req: AdminRequestLike): void {
  const expected = process.env.ARCHAI_ADMIN_TOKEN?.trim() || '';
  if (expected) {
    const actual = extractAdminToken(req.headers);
    if (!actual) {
      throw new HttpError(
        401,
        '需要管理员鉴权：请填写管理员令牌或携带 X-Archai-Admin-Token / Authorization: Bearer',
      );
    }
    if (!safeTokenEquals(actual, expected)) {
      throw new HttpError(403, '管理员令牌无效，无权修改系统配置');
    }
    return;
  }

  const remoteIp = req.ip || req.socket?.remoteAddress || '';
  if (!isLoopbackIp(remoteIp)) {
    throw new HttpError(
      403,
      '共享/非本机访问修改系统配置前，请先在服务端配置 ARCHAI_ADMIN_TOKEN 并以管理员身份验证',
    );
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AdminRequestLike>();
    assertAdminAccess(req);
    return true;
  }
}
